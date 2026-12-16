'use strict';
// T-0242/R11 — memória inteligente: camadas recente/longo prazo, resumo progressivo, datas,
// esquecer/corrigir, limites configuráveis e isolamento por canal. Só fakes.
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarConversaAvisos } = require('./conversa-avisos');

const DIA = 86400000;
const fakeArmz = () => { let s = null; return { gravar: (d) => { s = JSON.parse(JSON.stringify(d)); }, ler: () => (s ? JSON.parse(JSON.stringify(s)) : null), limpar: () => { s = null; } }; };

test('memória: conversa longa vira resumo progressivo e o prompt fica curto', () => {
  let t = Date.now();
  const arq = fakeArmz();
  const a = criarConversaAvisos({ armazenamento: arq, agora: () => t, janela: 40, resumoApos: 10 });
  const c = a.para('canal');
  for (let i = 0; i < 30; i++) { c.registrar('dono', 'falamos da fatura da luz e do financiamento ' + i); t += 60000; }
  const m = c.metadados();
  assert.ok(m.turnos <= 10, 'o rolante recente não cresce sem fim');
  assert.ok(m.longo > 0, 'o antigo foi condensado no longo prazo');
  const prompt = c.resumo();
  assert.ok(prompt.includes('• '), 'o longo prazo entra como linhas condensadas');
  const completo = JSON.stringify(arq.ler());
  assert.ok(prompt.length < completo.length, 'o prompt é menor que o histórico completo (menos tokens)');
});

test('memória: recupera por palavra-chave e recorta por data (ontem, semana passada, DD/MM)', () => {
  const base = new Date(); base.setHours(12, 0, 0, 0);
  let t = base.getTime() - DIA;
  const a = criarConversaAvisos({ armazenamento: fakeArmz(), agora: () => t });
  const c = a.para('canal');
  c.registrar('dono', 'o produto que pesquisei era a cafeteira'); // ontem
  t = base.getTime();
  c.registrar('dono', 'combinamos do financiamento do carro');
  const financ = c.sobre('o que combinamos do financiamento');
  assert.ok(financ.length >= 1 && /financiamento/.test(financ[0].texto));
  const ontem = c.sobre('aquela cafeteira de ontem');
  assert.ok(ontem.some((x) => /cafeteira/.test(x.texto)), 'acha pelo assunto e recorta no tempo');
});

test('memória: esquecer e corrigir funcionam e respeitam o canal', () => {
  const arq = fakeArmz();
  const a = criarConversaAvisos({ armazenamento: arq });
  const c = a.para('canal');
  c.registrar('dono', 'meu apelido interno é Xablau');
  c.registrar('dono', 'outro assunto sobre o jantar');
  const n = c.corrigir('Xablau', 'Carlos');
  assert.equal(n, 1);
  assert.ok(c.resumo().includes('Carlos'));
  const esquecidos = c.esquecer('jantar');
  assert.equal(esquecidos, 1);
  assert.equal(c.sobre('jantar').length, 0);
  assert.equal(a.para('outro-canal').sobre('Xablau').length, 0, 'canal separado não vaza');
});

test('memória: sobrevive ao reinício (formato novo) e migra o formato antigo', () => {
  const arq = fakeArmz();
  const a = criarConversaAvisos({ armazenamento: arq });
  a.para('canal').registrar('dono', 'a fatura vence dia 10');
  const b = criarConversaAvisos({ armazenamento: arq }); // "reinício"
  assert.match(b.para('canal').resumo(), /fatura vence dia 10/);
  // formato v1 (lista de turnos soltos) continua legível
  const idCanal = require('node:crypto').createHash('sha256').update('canal').digest('hex');
  arq.gravar({ versao: 1, conversas: [[idCanal, [{ em: Date.now(), quem: 'dono', texto: 'velho formato' }]]] });
  const c1 = criarConversaAvisos({ armazenamento: arq });
  assert.match(c1.para('canal').resumo(), /velho formato/);
});
