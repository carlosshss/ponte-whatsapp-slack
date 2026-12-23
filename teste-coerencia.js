'use strict';
// Checagem diária de coerência (coerencia.js). Fixture anonimizada, relógio fixo e `enviar` fake.
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarCoerencia } = require('./coerencia');

const MANHA = Date.parse('2026-12-21T08:00:00-03:00');
const DIA = 86400000;

function fixture() {
  return {
    contas: { lanc: [
      { n: 1, nome: 'Luz fictícia', valor: 100, data: '2026-12-28', tipo: 'despesa', pago: false },
      { n: 2, nome: 'Água fictícia', valor: 50.5, data: '2026-12-30', tipo: 'despesa', pago: false },
      { n: 3, nome: 'Internet fictícia', valor: 80, data: '2027-01-10', tipo: 'despesa', pago: false },
    ], fixos: [] },
    banco: { saldos: { em: MANHA, total: 3000.5, contas: [{ nome: 'Banco fictício', valor: 3000.5 }], guardado: [], totalGuardado: 0 } },
    extras: { gastos: [
      { id: 1, dia: '2026-12-10', valor: 100, cat: 'mercado', estab: 'Mercado fictício', pluggyId: 'tr-1' },
      { id: 2, dia: '2026-12-11', valor: 50.25, cat: 'mercado', estab: 'Feira fictícia', pluggyId: 'tr-2' },
      { id: 3, dia: '2026-12-12', valor: 30, cat: 'outros', estab: 'Loja qualquer fictícia', pluggyId: 'tr-3' },
    ] },
  };
}
function montar(t, { estado = fixture(), orcamento, ajustar = (c) => c, extrato = async () => [{ id: 'e1', amount: -10 }, { id: 'e2', amount: -20 }] } = {}) {
  t.mock.timers.enable({ apis: ['Date'], now: MANHA });
  const relogio = { t: MANHA }, enviados = [];
  const contas = ajustar(require('./contas').criarContas({ estado, salvarEstado() {} }));
  const c = criarCoerencia({ estado, orcamento, agora: () => relogio.t, contas, extrato, enviar: async (texto) => { enviados.push(texto); return 'ok'; } });
  return { c, estado, enviados, relogio };
}

test('tudo ok: grava "ok" e não avisa', async (t) => {
  const { c, estado, enviados } = montar(t);
  const r = await c.executar();
  assert.equal(r.ok, true);
  assert.deepEqual(estado.coerencia.divergencias, []);
  assert.equal(estado.coerencia.dia, '2026-12-21');
  assert.equal(estado.coerencia.ok, true);
  assert.deepEqual(enviados, []);
  assert.equal(c.painel().ok, true);
});

test('uma divergência gera aviso com número, onde e valores', async (t) => {
  const { c, estado, enviados } = montar(t, { ajustar: (x) => ({ ...x, textoLivre: () => x.textoLivre().replace('R$ 3.000,50', 'R$ 3.100,50') }) });
  const r = await c.executar();
  assert.equal(r.ok, false);
  assert.equal(r.divergencias.length, 1);
  assert.equal(r.divergencias[0].numero, 'saldo livre (disponível agora)');
  assert.match(r.divergencias[0].onde, /whatsapp/);
  assert.equal(r.divergencias[0].valores.payload, 3000.5);
  assert.equal(r.divergencias[0].valores.whatsapp, 3100.5);
  assert.equal(enviados.length, 1);
  assert.match(enviados[0], /saldo livre/);
  assert.match(enviados[0], /R\$ 3\.000,50/);
  assert.match(enviados[0], /R\$ 3\.100,50/);
  assert.match(enviados[0], /whatsapp/);
  assert.equal(estado.coerencia.ok, false);
  assert.ok(estado.coerencia.avisadoEm);
});

test('total das contas dos 30 dias diferente do texto do WhatsApp é divergência', async (t) => {
  const { c, enviados } = montar(t, { ajustar: (x) => ({ ...x, aPagar: (h) => x.aPagar(h).replace('Total: R$ 230,50', 'Total: R$ 999,00') }) });
  const r = await c.executar();
  assert.deepEqual(r.divergencias.map((d) => d.numero), ['contas dos próximos 30 dias']);
  assert.equal(r.divergencias[0].valores.payload, 230.5);
  assert.equal(r.divergencias[0].valores.whatsapp, 999);
  assert.equal(enviados.length, 1);
});

test('prestação da casa na janela: entra no Falta pagar uma vez só, com um número igual em todo lugar; diferença de verdade continua avisando', async (t) => {
  const comCasa = () => { const e = fixture(); e.contas.fin = { f1: { id: 'f1', nome: 'Contrato fictício', pagamentos: [{ data: '2026-12-10', valor: 2000 }] } }; e.banco.cartoes = { lista: [{ nome: 'Cartão fictício', aVista: 0, parcial: false, compras: [], parcelas: [] }], totalAVista: 0, totalFechadas: 0, totalParcelas: 0 }; e.contas.lanc.push({ n: 4, nome: 'Casa', valor: 2000, data: '2027-01-10', tipo: 'despesa', pago: false }); return e; };
  const { c, enviados } = montar(t, { estado: comCasa(), ajustar: (x) => { assert.match(x.aPagar(new Date(MANHA)), /Total: R\$ 2\.230,50/); return x; } });
  assert.deepEqual((await c.executar()).divergencias, []);
  assert.deepEqual(enviados, []);
  t.mock.timers.reset();
  const faltando = montar(t, { estado: comCasa(), ajustar: (x) => ({ ...x, contasDaJanela: (...a) => x.contasDaJanela(...a).slice(1) }) });
  const r = await faltando.c.executar();
  assert.deepEqual(r.divergencias.map((d) => d.numero), ['contas dos próximos 30 dias']);
  assert.deepEqual(r.divergencias[0].valores, { payload: 2230.5, 'contas.contasDaJanela': 2130.5, 'totais-painel.faltaPagar': 2230.5, whatsapp: 2230.5 });
});

test('fatura diferente da soma dos lançamentos é divergência', async (t) => {
  const { c } = montar(t, { ajustar: (x) => ({ ...x, doPainel: (...a) => {
    const p = x.doPainel(...a);
    return { ...p, cartoes: { lista: [{ nome: 'Cartão fictício', aVista: 500, parcial: false, compras: [{ valor: 300 }, { valor: 180 }] }, { nome: 'Outro fictício', aVista: 90, parcial: false, compras: [{ valor: 90 }] }], casa: null } };
  } }) });
  const r = await c.checar();
  const f = r.divergencias.filter((d) => /fatura de/.test(d.numero));
  assert.equal(f.length, 1);
  assert.match(f[0].numero, /Cartão fictício/);
  assert.deepEqual(f[0].valores, { fatura: 500, 'soma dos lançamentos': 480, diferenca: 20 });
});

test('lançamento duplicado é detectado nos gastos e no extrato', async (t) => {
  const estado = fixture();
  estado.extras.gastos.push({ id: 4, dia: '2026-12-10', valor: 100, cat: 'mercado', estab: 'Mercado fictício', pluggyId: 'tr-1' }); // a mesma compra do gasto 1 (mesmo pluggyId, valor, dia e descrição) lançada de novo
  estado.extras.gastos.push({ id: 2, dia: '2026-12-14', valor: 7, cat: 'mercado', estab: 'Padaria fictícia' }); // mesmo id do gasto 2, sem pluggyId
  const { c, enviados } = montar(t, { estado, extrato: async () => [{ id: 'e1', amount: -10 }, { id: 'e1', amount: -10 }, { id: 'e2', amount: -20 }] });
  const r = await c.executar();
  const dup = r.divergencias.filter((d) => /duplicado/.test(d.numero));
  assert.deepEqual(dup.map((d) => [d.numero, d.valores.chave, d.valores.quantidade]), [
    ['lançamento duplicado nos gastos', 'pluggyId tr-1', 2],
    ['lançamento duplicado nos gastos', 'id 2', 2],
    ['lançamento duplicado no extrato', 'id e1', 2]]);
  assert.equal(enviados.length, 1);
  assert.match(enviados[0], /pluggyId tr-1/);
  assert.match(enviados[0], /extrato/);
});

test('a 2ª execução no mesmo dia não repete o aviso; no dia seguinte volta a checar', async (t) => {
  const { c, enviados, relogio, estado } = montar(t, { ajustar: (x) => ({ ...x, textoLivre: () => 'Disponível agora: R$ 1,00*' }) });
  assert.equal(c.devida(), true);
  await c.executar();
  assert.equal(enviados.length, 1);
  assert.equal(c.devida(), false);
  relogio.t += 60 * 60000;
  const segunda = await c.executar();
  assert.equal(segunda.repetida, true);
  assert.equal(enviados.length, 1);
  relogio.t += DIA; // outro dia, de manhã
  assert.equal(c.devida(), true);
  await c.executar();
  assert.equal(enviados.length, 2);
  assert.equal(estado.coerencia.dia, '2026-12-22');
});

test('só roda de manhã (America/Sao_Paulo)', async (t) => {
  const { c, relogio } = montar(t);
  relogio.t = Date.parse('2026-12-21T05:30:00-03:00'); assert.equal(c.devida(), false);
  relogio.t = Date.parse('2026-12-21T07:00:00-03:00'); assert.equal(c.devida(), true);
  relogio.t = Date.parse('2026-12-21T12:00:00-03:00'); assert.equal(c.devida(), false);
});

test('sem leitura do extrato ou do banco: não conta como conferido', async (t) => {
  const estado = fixture(); delete estado.banco;
  const { c } = montar(t, { estado, extrato: async () => null });
  const r = await c.checar();
  assert.equal(r.ok, true);
  assert.ok(r.naoConferidos.some((x) => /extrato/.test(x)));
  assert.ok(r.naoConferidos.some((x) => /saldo livre/.test(x)));
});

test('itens de uma mesma nota (mesmo pluggyId, valores ou descrições diferentes) não são duplicados', async (t) => {
  const estado = fixture();
  estado.extras.gastos.push(
    { id: 10, dia: '2026-12-15', valor: 12.5, cat: 'mercado', estab: 'Mercado fictício', desc: 'Arroz', pluggyId: 'nota-1' },
    { id: 11, dia: '2026-12-15', valor: 8, cat: 'mercado', estab: 'Mercado fictício', desc: 'Feijão', pluggyId: 'nota-1' },
    { id: 12, dia: '2026-12-15', valor: 8, cat: 'mercado', estab: 'Mercado fictício', desc: 'Leite', pluggyId: 'nota-1' }, // mesmo valor, outra descrição
    { id: 13, dia: '2026-12-15', valor: 9, cat: 'mercado', estab: 'Mercado fictício', desc: 'Leite', pluggyId: 'nota-1' }); // mesma descrição, outro valor
  const { c, enviados } = montar(t, { estado });
  const r = await c.executar();
  assert.deepEqual(r.divergencias.filter((d) => /duplicado/.test(d.numero)), []);
  assert.deepEqual(enviados, []);
});

test('a mesma compra lançada duas vezes (mesmo pluggyId, valor, dia e descrição) alarma', async (t) => {
  const estado = fixture();
  estado.extras.gastos.push(
    { id: 20, dia: '2026-12-15', valor: 8, cat: 'mercado', estab: 'Mercado fictício', desc: 'Leite', pluggyId: 'nota-2' },
    { id: 21, dia: '2026-12-15', valor: 8, cat: 'mercado', estab: 'Mercado fictício', desc: 'Leite', pluggyId: 'nota-2' });
  const { c, enviados } = montar(t, { estado });
  const r = await c.executar();
  const dup = r.divergencias.filter((d) => /duplicado/.test(d.numero));
  assert.deepEqual(dup.map((d) => [d.valores.chave, d.valores.quantidade]), [['pluggyId nota-2', 2]]);
  assert.equal(enviados.length, 1);
});

const comFaturas = (lista) => ({ ajustar: (x) => ({ ...x, doPainel: (...a) => ({ ...x.doPainel(...a), cartoes: { lista, casa: null } }) }) });

test('fatura que o banco não detalhou (compras incompletas ou vazias) vai para naoConferidos, sem alarme', async (t) => {
  const incompleta = { nome: 'Cartão fictício', aVista: 500, parcial: false, compras: [{ valor: 300 }, { valor: 180 }], conferencia: { faturaAberta: 500, somaCompras: 480, diferenca: 20, bate: false } };
  const vazia = { nome: 'Outro fictício', aVista: 90, parcial: false, compras: [], conferencia: { faturaAberta: 90, somaCompras: 0, diferenca: 90, bate: false } };
  const semConferencia = { nome: 'Terceiro fictício', aVista: 70, parcial: false, compras: [] };
  const { c, enviados } = montar(t, comFaturas([incompleta, vazia, semConferencia]));
  const r = await c.executar();
  assert.deepEqual(r.divergencias.filter((d) => /fatura de/.test(d.numero)), []);
  assert.equal(r.ok, true);
  assert.deepEqual(enviados, []);
  for (const nome of ['Cartão fictício', 'Outro fictício', 'Terceiro fictício']) {
    assert.ok(r.naoConferidos.some((x) => x.includes(nome) && /o banco não detalhou as compras/.test(x)), nome);
  }
});

test('fatura com compras detalhadas e soma diferente do total do banco alarma; a que bate não', async (t) => {
  const detalhada = { nome: 'Cartão fictício', aVista: 500, parcial: false, compras: [{ valor: 300 }, { valor: 180 }], conferencia: { faturaAberta: 500, somaCompras: 480, diferenca: 0, bate: true } };
  const certa = { nome: 'Outro fictício', aVista: 90, parcial: false, compras: [{ valor: 90 }], conferencia: { faturaAberta: 90, somaCompras: 90, diferenca: 0, bate: true } };
  const { c, enviados } = montar(t, comFaturas([detalhada, certa]));
  const r = await c.executar();
  const f = r.divergencias.filter((d) => /fatura de/.test(d.numero));
  assert.equal(f.length, 1);
  assert.match(f[0].numero, /Cartão fictício/);
  assert.deepEqual(f[0].valores, { fatura: 500, 'soma dos lançamentos': 480, diferenca: 20 });
  assert.equal(enviados.length, 1);
  assert.ok(!r.naoConferidos.some((x) => /o banco não detalhou/.test(x)));
});

test('--simular não grava o arquivo, não envia mensagem e não chama a API do banco', async (t) => {
  const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), { execFileSync } = require('child_process');
  const { simular } = require('./coerencia');
  t.mock.timers.enable({ apis: ['Date'], now: MANHA });
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'simular-'));
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  const arq = path.join(pasta, 'estado.json');
  const estado = fixture(); estado.extras.gastos.push({ id: 2, dia: '2026-12-14', valor: 7, cat: 'mercado', estab: 'Padaria fictícia' }); // um id repetido
  fs.writeFileSync(arq, JSON.stringify(estado));
  const hash = () => crypto.createHash('sha256').update(fs.readFileSync(arq)).digest('hex');
  const antes = hash(), mtime = fs.statSync(arq).mtimeMs;
  const r = await simular(arq);
  assert.equal(hash(), antes);
  assert.equal(fs.statSync(arq).mtimeMs, mtime);
  assert.deepEqual(fs.readdirSync(pasta), ['estado.json']);
  assert.deepEqual(r.enviados, []);
  assert.equal(r.ok, false);
  assert.ok(r.divergencias.some((d) => d.valores.chave === 'id 2'));
  assert.ok(r.naoConferidos.some((x) => /extrato do banco \(simulação sem API\)/.test(x)));
  assert.ok(r.fakes.some((x) => /sem API/.test(x)));
  // pela linha de comando: mesma saída legível e o arquivo continua igual
  const saida = execFileSync(process.execPath, ['coerencia.js', '--simular', arq], { cwd: __dirname, encoding: 'utf8' });
  assert.match(saida, /Divergências: \d+/);
  assert.match(saida, /simulação sem API/);
  assert.equal(hash(), antes);
});

test('L03: orçamento real concilia gastos, fontes e categorias', async t => {
  const estado = fixture();
  estado.orcamentos = { '2026-12': { mercado: 200 } };
  const { c } = montar(t, { estado });
  const r = await c.executar();
  assert.deepEqual(r.divergencias, []);
  assert.doesNotMatch(r.naoConferidos.join(' '), /orçamento/);
});

test('L03: divergências do orçamento e da classificação chegam ao aviso', async t => {
  const orcamento = { ...require('./orcamento'), doPainel: () => ({
    total: { conhecido: 100 }, linhas: [{ conhecido: 99.90 }], porFonte: { banco: { total: 100 } },
    aClassificar: { total: 15.15, itens: [{ valor: 15 }] },
  }) };
  const { c, enviados } = montar(t, { orcamento });
  const r = await c.executar();
  for (const [numero, valores] of [
    ['orçamento: total da Casa = soma por categoria', [100, 99.9]],
    ['orçamento: a classificar = soma dos itens', [15.15, 15]],
  ]) {
    assert.deepEqual(Object.values(r.divergencias.find(x => x.numero === numero).valores), valores);
    const linha = enviados[0].split('\n').find(l => l.includes(numero));
    for (const v of valores) assert.ok(linha.includes('R$ ' + v.toFixed(2).replace('.', ',')));
  }
});

test('L03: compromissos divergentes aparecem no aviso com os dois valores', async t => {
  const { c, enviados } = montar(t, { ajustar: contas => ({ ...contas, livre(p) {
    const v = contas.livre(p);
    v.detalheCompromissos.somaItens = 150.40;
    return v;
  } }) });
  const r = await c.executar();
  assert.deepEqual(r.divergencias.find(x => x.numero === 'compromissos do mês = soma dos itens').valores, { total: 150.50, 'soma dos itens': 150.40 });
  assert.match(enviados[0], /compromissos do mês.*150,50.*150,40/);
});
