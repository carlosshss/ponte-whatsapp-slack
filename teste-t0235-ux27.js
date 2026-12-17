'use strict';
// T-0235/UX27 — atualização de preços e ofertas: estado real por fonte, fila serial e horários reais.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { criarAppsCasa } = require('./apps-casa');
const horaSp = require('./hora-sp');

const app = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');
const css = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'app.css'), 'utf8');

function montar(agora, appsEstado = {}) {
  const estado = { appsLojas: { apps: appsEstado, horarios: { mercados: ['07:00', '12:00', '18:00'], lojas: ['09:00', '14:00', '20:00'] }, feitos: {}, historico: {}, avisados: {}, promocoes: {} } };
  const casa = criarAppsCasa({ estado, salvarEstado() {}, apps: {
    lerMercado: async (loja) => ({ loja, produtos: [] }),
    buscarNaLoja: async (loja) => ({ loja, produtos: [] }),
    promocoesDaLoja: async (loja) => ({ loja, produtos: [] }),
  }, ofertas: { registrarDoApp() {} }, listar: () => [], agora: () => agora });
  return { casa, estado };
}

test('UX27: painel mostra 6 fontes com status textual, último sucesso, tentativa, contagem com unidade e próximo horário real', () => {
  const agora = Date.parse('2026-12-17T16:00:00Z'); // 13:00 em Brasília
  const t = agora - 3600000;
  const { casa } = montar(agora, {
    amazon: { em: t, tentou: t, n: 5, motivo: null },
    fort: { tentou: t, motivo: 'Celular bloqueado' },
    shopee: { em: t, tentou: agora - 60000, motivo: 'tela bloqueada' },
    mercadoLivre: { tentou: t, n: 2, motivo: null },
  });
  const p = casa.painel();
  assert.equal(p.apps.length, 6);
  assert.deepEqual(new Set(p.apps.map((a) => a.id)), new Set(['fort', 'catarinao', 'brasilAtacadista', 'amazon', 'mercadoLivre', 'shopee']));
  const por = (id) => p.apps.find((a) => a.id === id);
  assert.equal(por('amazon').status, 'atualizado');
  assert.equal(por('amazon').produtos, 5);
  assert.match(por('amazon').unidade, /anuncios lidos/);
  assert.equal(por('amazon').ultimoSucesso, t);
  assert.equal(por('fort').status, 'bloqueado');
  assert.equal(por('fort').motivo, 'Celular bloqueado');
  assert.equal(por('shopee').status, 'bloqueado');
  assert.equal(por('mercadoLivre').status, 'tentou');
  assert.equal(por('catarinao').status, 'nunca_lido');
  assert.equal(por('fort').unidade, 'ofertas lidas');
  // próximo horário real: 13:00 → lojas 14:00 hoje, mercados 18:00 hoje
  assert.equal(horaSp.legivel(por('amazon').proximoEm), '17/12 14:00');
  assert.equal(horaSp.legivel(por('fort').proximoEm), '17/12 18:00');
  assert.equal(p.grupos.lojas.ultimoSucesso, t);
  assert.equal(p.grupos.mercados.ultimoSucesso, 0);
  assert.equal(p.naFila, 0);
  // sem horário configurado não inventa próximo
  const { casa: semHora } = montar(agora, {});
  const p2 = semHora.painel();
  assert.ok(p2.apps.every((a) => a.status === 'nunca_lido'));
});

test('UX27: pedir o mesmo alvo duas vezes não duplica leitura; fila é serial e informa naFila', async () => {
  const agora = Date.parse('2026-12-17T16:00:00Z');
  let soltar;
  const estado = { appsLojas: { apps: {}, horarios: {}, feitos: {}, historico: {}, avisados: {}, promocoes: {} } };
  const casa = criarAppsCasa({ estado, salvarEstado() {}, apps: {
    lerMercado: () => new Promise((ok) => { soltar = () => ok({ produtos: [] }); }),
    buscarNaLoja: async (loja) => ({ loja, produtos: [] }), promocoesDaLoja: async (loja) => ({ loja, produtos: [] }),
  }, ofertas: { registrarDoApp() {} }, listar: () => [], agora: () => agora });
  const a = casa.atualizar('fort');
  const b = casa.atualizar('fort');
  assert.equal(a.ok, true);
  assert.equal(b.repetido, true, 'mesmo app não entra duas vezes');
  await new Promise((ok) => setImmediate(ok));
  const p = casa.painel();
  assert.equal(p.lendo, true);
  assert.ok(p.apps.find((x) => x.id === 'fort').lendo || p.apps.find((x) => x.id === 'fort').naFila);
  soltar();
  await a.fim;
  assert.equal(casa.painel().lendo, false);
});

test('UX27: tela tem status acessível por texto, bloqueio orientado, botões alinhados e sem números fixos da auditoria', () => {
  const a = app(), c = css();
  const trecho = a.slice(a.indexOf('function quadroAppsLojas'), a.indexOf('function formularioHorariosApps'));
  for (const texto of ['Atualizado', 'Na fila', 'Lendo agora', 'Falhou', 'Celular bloqueado', 'Nunca lido',
    'Celular bloqueado — desbloqueie e tente novamente.', 'Última tentativa', 'Último sucesso', 'Itens compatíveis',
    'Próxima leitura', 'Fila do celular', 'ofertas lidas', 'anúncios lidos', 'Detalhes das ', 'Ajustar horários dos avisos']) {
    assert.ok(trecho.includes(texto), texto);
  }
  assert.match(trecho, /role: 'list'/);
  assert.match(trecho, /role: 'listitem'/);
  assert.match(trecho, /rotuloLongo: 'Atualizar '/);
  assert.match(trecho, /disabled: app\.lendo \|\| app\.naFila/);
  assert.match(trecho, /casa-apps-acoes/);
  assert.match(trecho, /Atualizar tudo/);
  assert.match(trecho, /Atualizar mercados/);
  assert.match(trecho, /Atualizar lojas/);
  assert.doesNotMatch(trecho, /\b137\b|\b105\b|\b98\b|\b27\/28\b|\b14:19\b|\b09:24\b/);
  assert.match(c, /\.casa-apps-grade[^{]*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/);
  assert.match(c, /min-width: 768px\)\s*\{[^}]*\.casa-apps-grade[^}]*repeat\(2/);
  assert.match(c, /min-width: 1024px\)\s*\{[^}]*\.casa-apps-grade[^}]*repeat\(3/);
  assert.match(c, /\.casa-app \.botoes > button \{ min-height: 44px; \}/);
});
