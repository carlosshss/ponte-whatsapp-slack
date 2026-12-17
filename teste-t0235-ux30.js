'use strict';
// T-0235/UX30 — lotes/validade e compras recorrentes: ordenação, baixa validada, unidades e datas locais.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { criarExtras } = require('./extras');
const { criarMercado } = require('./mercado');
const { criarPainelCasa } = require('./painel-casa');
const R = require('./recorrencias');

const app = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');
const montar = () => {
  const estado = { extras: { estoque: {} } };
  const extras = criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado() {} });
  const mercado = criarMercado({ estado, salvarEstado() {}, claude: async () => '{"ofertas":[]}' });
  const painel = criarPainelCasa({ estado, salvarEstado() {}, extras, mercado });
  return { estado, extras, painel };
};

test('UX30: lotes por urgência, baixa parcial validada e quantidade sem lote não vira validade', () => {
  const { painel } = montar();
  painel.acao({ acao: 'estoqueNovo', nome: 'Arroz', estado: 'tem', disponivel: '8', minimo: '1' });
  assert.equal(painel.acao({ acao: 'loteNovo', nome: 'Arroz', qtd: '5', entrada: '2026-12-01', validade: '2020-01-01' }).ok, true);
  assert.equal(painel.acao({ acao: 'loteNovo', nome: 'Arroz', qtd: '3', entrada: '2026-12-02', validade: '2999-12-31' }).ok, true);
  const d = painel.dados();
  const item = d.lotes.itens.find((x) => x.nome === 'Arroz');
  assert.equal(item.lotes.length, 2);
  assert.equal(item.lotes.find((l) => l.validade === '2020-01-01').estado, 'vencido');
  assert.equal(item.lotes.find((l) => l.validade === '2999-12-31').estado, 'ok');
  const vencido = item.lotes.find((l) => l.validade === '2020-01-01');
  assert.equal(painel.acao({ acao: 'loteBaixa', nome: 'Arroz', lote: vencido.id, qtd: 6, motivo: 'vencimento' }).ok, false, 'saldo insuficiente');
  assert.equal(painel.acao({ acao: 'loteBaixa', nome: 'Arroz', lote: vencido.id, qtd: 5, motivo: 'vencimento' }).ok, true);
  const depois = painel.dados().lotes.itens.find((x) => x.nome === 'Arroz');
  assert.equal(depois.lotes.length, 1, 'baixa zerou o vencido sem apagar o lote válido');
  assert.equal(depois.lotes[0].validade, '2999-12-31');
  // item com quantidade e sem lote aparece como "sem lote", não como validade registrada
  painel.acao({ acao: 'estoqueNovo', nome: 'Feijão', estado: 'tem', disponivel: '2' });
  const feijao = painel.dados().lotes.itens.find((x) => x.nome === 'Feijão');
  assert.equal(feijao.lotes.length, 0);
  const a = app();
  const lotes = a.slice(a.indexOf('function lotesDaCasa'), a.indexOf('function orcamentoDaCasa'));
  assert.match(lotes, /ordemUrgencia/);
  assert.match(lotes, /linhas\.sort\(\(a, b\) => a\.urg - b\.urg/);
  assert.match(lotes, /Sem lote registrado/);
  assert.match(lotes, /não é registro de validade/);
  assert.match(lotes, /Registrar\/consultar quantidade no estoque/);
  assert.match(lotes, /qtd\.setAttribute\('min', '0\.000001'\)/);
});

test('UX30: recorrência valida quantidade, período, mínimo e data real, sem duplicar ao salvar duas vezes', () => {
  const { estado, painel } = montar();
  painel.acao({ acao: 'estoqueNovo', nome: 'Café 500g', estado: 'tem', qtd: '1', un: 'kg', disponivel: '2', minimo: '1' });
  const invalidas = [
    { qtd: 0, aCadaDias: 15, proximaEm: '2026-12-20' },
    { qtd: 2, aCadaDias: 0, proximaEm: '2026-12-20' },
    { qtd: 2, aCadaDias: 1.5, proximaEm: '2026-12-20' },
    { qtd: 2, aCadaDias: 15, proximaEm: '2026-02-31' },
    { qtd: 2, aCadaDias: 15, proximaEm: '2026-12-20', minimo: -1 },
  ];
  for (const c of invalidas) assert.equal(R.configurar(estado.extras, 'Café 500g', c).ok, false, JSON.stringify(c));
  assert.equal(painel.acao({ acao: 'recorrenciaConfigurar', nome: 'Café 500g', qtd: 2, aCadaDias: 15, proximaEm: '2026-12-20', minimo: 1, loja: 'Fort' }).ok, true);
  assert.equal(painel.acao({ acao: 'recorrenciaConfigurar', nome: 'Café 500g', qtd: 2, aCadaDias: 15, proximaEm: '2026-12-20', minimo: 1, loja: 'Fort' }).ok, true);
  const r = painel.dados().recorrencia.configuradas.find((x) => x.nome === 'Café 500g');
  assert.equal(r.qtd, 2); assert.equal(r.aCadaDias, 15); assert.equal(r.proximaEm, '2026-12-20');
  assert.equal(r.loja, 'Fort');
  assert.equal(painel.dados().recorrencia.configuradas.filter((x) => x.nome === 'Café 500g').length, 1, 'reconfigurar não duplica');
  // editar só a quantidade preserva data e loja
  assert.equal(R.configurar(estado.extras, 'Café 500g', { qtd: 3, aCadaDias: 20 }).ok, true);
  const editada = estado.extras.estoque[Object.keys(estado.extras.estoque)[0]].recorrencia;
  assert.equal(editada.proximaEm, '2026-12-20');
  assert.equal(editada.loja, 'Fort');
  const sugestoes = R.sugestoes(estado.extras, Date.parse('2026-12-20T15:00:00Z'));
  assert.equal(sugestoes.length, 1);
  assert.equal(sugestoes[0].id, 'rec-' + Object.keys(estado.extras.estoque)[0] + '-2026-12-20');
  assert.equal(R.sugestoes(estado.extras, Date.parse('2026-12-20T15:00:00Z'))[0].id, sugestoes[0].id, 'recálculo idempotente');
});

test('UX30: tela mostra unidade do produto, diferença intervalo x próxima data e loja como texto livre', () => {
  const a = app();
  const rec = a.slice(a.indexOf('function recorrenciaDaCasa'), a.indexOf('const campoCasa'));
  for (const texto of ['rotuloQtd', 'rotuloMin', 'unidades', 'A cada quantos dias (intervalo)',
    'Próxima reposição (primeira data)', 'não garante disponibilidade nem vira fonte fora dos apps',
    'próxima compra prevista', 'sem data definida', 'America/Sao_Paulo']) assert.ok(rec.includes(texto), texto);
  assert.doesNotMatch(rec, /new Date\(\)\.toISOString\(\)\.slice\(0, 10\)/);
});
