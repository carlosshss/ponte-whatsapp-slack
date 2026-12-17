'use strict';
// T-0235/UX41 — apps e ofertas: estado real do ciclo/fila por fonte e resumo acessível antes da grade.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { criarAppsCasa } = require('./apps-casa');
const app = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');
const css = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'app.css'), 'utf8');

const montar = () => {
  const estado = { appsLojas: { apps: {}, horarios: { mercados: ['07:00', '12:00', '18:00'], lojas: ['09:00', '14:00', '20:00'] }, feitos: {}, historico: {}, avisados: {}, promocoes: {} } };
  const apps = {
    lerMercado: async (loja) => ({ loja, produtos: [{ loja, produto: 'Arroz Tio João 1kg', preco: 9.9, frete: 0 }] }),
    buscarNaLoja: async (loja) => ({ loja, produtos: [{ loja, produto: 'Arroz Tio João 1kg', preco: 10.5, frete: 0 }] }),
    promocoesDaLoja: async (loja) => ({ loja, produtos: [] }),
  };
  const agora = Date.parse('2026-12-17T15:00:00Z');
  const casa = criarAppsCasa({ estado, salvarEstado() {}, apps, ofertas: { registrarDoApp() {} }, listar: () => [{ nome: 'Arroz 1kg', estado: 'acabou' }], agora: () => agora });
  return { casa, estado, apps, agora };
};

test('UX41: cada fonte expõe tentativa, sucesso, tipo/resultados do ciclo, compatíveis, fila real e próxima leitura', async () => {
  const { casa } = montar();
  await casa.atualizar('fort').fim;
  const p = casa.painel();
  const fort = p.apps.find((a) => a.id === 'fort');
  assert.equal(fort.status, 'atualizado');
  assert.equal(fort.tipoCiclo, 'mercado');
  assert.equal(fort.resultadosCiclo, 1);
  assert.equal(fort.anunciosTotais, 1);
  assert.equal(fort.itensCompativeis, 1);
  assert.ok(fort.ultimoSucesso > 0);
  assert.ok(fort.ultimaTentativa > 0);
  assert.ok(fort.proximoEm > 0);
  assert.deepEqual(p.fila, { total: 0, aguardando: 0, lendo: null });
  assert.equal(p.ultimoCicloConcluido.tipo, 'mercado');
  assert.match(p.ultimoCicloConcluido.texto, /Ciclo concluído/);
});

test('UX41: leitura em curso conta a fila real, o item corrente e não diz Atualizado na falha seguinte', async () => {
  const { casa, apps, agora } = montar();
  await casa.atualizar('amazon').fim;
  const antes = casa.painel().apps.find((a) => a.id === 'amazon');
  assert.equal(antes.status, 'atualizado');
  // próxima tentativa falha: último sucesso anterior fica preservado, status não é Atualizado
  apps.buscarNaLoja = async (loja) => { if (loja === 'amazon') throw new Error('tela bloqueada'); return { loja, produtos: [] }; };
  await casa.atualizar('amazon').fim;
  const depois = casa.painel().apps.find((a) => a.id === 'amazon');
  assert.notEqual(depois.status, 'atualizado');
  assert.equal(depois.ultimoSucesso, antes.ultimoSucesso);
  assert.ok(depois.ultimaTentativa >= antes.ultimaTentativa);
  assert.equal(depois.resultadosCiclo, 0);
  // fila em curso: uma leitura por vez, outra fonte aguardando
  const soltar = [];
  apps.lerMercado = (loja) => new Promise((ok) => { soltar.push(() => ok({ loja, produtos: [{ loja, produto: 'Arroz Tio João 1kg', preco: 9.9 }] })); });
  apps.buscarNaLoja = async (loja) => ({ loja, produtos: [{ loja, produto: 'Arroz Tio João 1kg', preco: 10.5 }] });
  const a = casa.atualizar('fort');
  const b = casa.atualizar('catarinao');
  await new Promise((ok) => setImmediate(ok));
  const meio = casa.painel();
  assert.ok(meio.lendo);
  assert.equal(meio.fila.total, 2, 'lendo + aguardando');
  assert.equal(meio.fila.aguardando, 1);
  assert.ok(meio.fila.lendo.rotulo);
  const fort = meio.apps.find((x) => x.id === 'fort');
  assert.equal(fort.lendo, true);
  assert.ok(fort.itemCorrente && fort.naFilaQuantidade >= 1);
  const cat = meio.apps.find((x) => x.id === 'catarinao');
  assert.equal(cat.naFila, true);
  assert.ok(cat.naFilaQuantidade >= 1);
  for (let i = 0; i < 10; i++) { await new Promise((ok) => setImmediate(ok)); while (soltar.length) soltar.shift()(); }
  await Promise.all([a.fim, b.fim]);
  assert.equal(casa.painel().fila.total, 0);
});

test('UX41: tela mostra resumo e atualização antes da grade, linguagem natural e sem horário agregado errado', () => {
  const a = app();
  assert.doesNotMatch(a, /preço\(s\) atual\(is\)/);
  assert.match(a, /itens em falta/);
  assert.match(a, /preços confirmados/);
  assert.match(a, /pedidos sem status/);
  const aba = a.slice(a.indexOf('function abaCasa('), a.indexOf('/** Data curta de Brasília'));
  const posStatus = aba.indexOf('quadroAppsLojas(x.appsLojas)');
  const posGrade = aba.indexOf('pagina === \'precos\' ? precosDaCasa');
  assert.ok(posStatus >= 0 && posGrade > posStatus, 'status antes da grade nas duas abas');
  const quadro = a.slice(a.indexOf('function quadroAppsLojas'), a.indexOf('function formularioHorariosApps'));
  for (const texto of ['Ciclo em andamento', 'Último ciclo concluído', 'Tipo do ciclo', 'Resultados do ciclo', 'Itens compatíveis',
    'Fila real: nada pendente', 'uma leitura por vez', 'Atualizado', 'Na fila', 'Lendo agora', 'Falhou', 'Celular bloqueado', 'Nunca lido',
    'Celular bloqueado — desbloqueie e tente novamente.', 'Detalhes das ', 'Ajustar horários dos avisos']) assert.ok(quadro.includes(texto), texto);
  assert.match(quadro, /role: 'list'/);
  assert.match(quadro, /role: 'listitem'/);
  assert.match(quadro, /disabled: app\.lendo \|\| app\.naFila/);
  assert.match(quadro, /casa-apps-acoes/);
  const of = a.slice(a.indexOf('function ofertasDaCasa'), a.indexOf('function cartaoPrecoDaLista'));
  assert.doesNotMatch(of, /Última leitura em ' \+ data\(ultimaLeitura\)/);
  assert.match(of, /Fontes e avisos/);
  assert.match(of, /apps\?\.apps/);
});

test('UX41: grade equalizada, botão no rodapé, colunas legíveis e larguras de 320 a 1440', () => {
  const c = css();
  assert.match(c, /\.casa-app \{[^}]*grid-template-rows:\s*auto 1fr auto/);
  assert.match(c, /\.casa-app \.botoes \{[^}]*margin-top:\s*auto/);
  assert.match(c, /\.casa-app-dados \{[^}]*grid-template-columns:\s*minmax\(0, auto\) minmax\(0, 1fr\)/);
  assert.match(c, /min-width: 768px\)\s*\{[^}]*\.casa-apps-grade[^}]*repeat\(2/);
  assert.match(c, /min-width: 1024px\)\s*\{[^}]*\.casa-apps-grade[^}]*repeat\(3/);
  assert.match(c, /max-width: 430px/);
});
