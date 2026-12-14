'use strict';
// Testes da P1 (painel): procedência dos dados, livro financeiro em centavos e correções do painel web.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');

const proc = require('./procedencia');
const fin = require('./financeiro-consolidado');

// ---------- M02: procedência ----------
test('procedência: ausente nunca vira zero; estimado e velho não passam por real', () => {
  const agora = Date.parse('2026-12-14T12:00:00Z');
  assert.equal(proc.classificarValor({ valor: null, agora }).estado, 'desconhecido');
  assert.equal(proc.classificarValor({ valor: '', agora }).estado, 'desconhecido');
  assert.equal(proc.classificarValor({ valor: 'abc', agora }).estado, 'desconhecido');
  assert.equal(proc.classificarValor({ valor: undefined, agora }).valor, null, 'sem valor não vira 0');
  assert.equal(proc.classificarValor({ valor: 0, agora }).estado, 'real', 'zero informado é um valor real');
  assert.equal(proc.classificarValor({ valor: 10, estimado: true, agora }).estado, 'estimado');
  const velho = proc.classificarValor({ valor: '12.5', em: agora - 3 * 3600000, maxIdadeMs: 3600000, agora });
  assert.equal(velho.estado, 'desatualizado');
  assert.equal(velho.valor, 12.5);
  assert.equal(proc.classificarValor({ valor: 1, em: agora - 60000, maxIdadeMs: 3600000, agora }).estado, 'real');
});

test('procedência: fonte sem leitura é desconhecida e falha posterior fica registrada', () => {
  const agora = 1_000_000_000;
  assert.equal(proc.estadoDaFonte({ agora }).estado, 'desconhecido');
  const f = proc.estadoDaFonte({ em: agora - 7200000, tentativaEm: agora - 60000, motivo: 'timeout', maxIdadeMs: 3600000, agora });
  assert.equal(f.estado, 'desatualizado');
  assert.equal(f.falhouDepoisDaUltimaLeitura, true);
  assert.equal(proc.estadoDaFonte({ em: agora - 1000, maxIdadeMs: 3600000, agora }).estado, 'real');
  assert.equal(proc.piorEstado(['real', 'estimado']), 'estimado');
  assert.equal(proc.piorEstado(['real', 'desatualizado', 'estimado']), 'desatualizado');
  assert.equal(proc.piorEstado(['real', 'desconhecido']), 'desconhecido');
});

// ---------- M03: livro em centavos ----------
const tx = (o) => ({ id: 't' + Math.random().toString(36).slice(2, 8), date: '2026-12-10T12:00:00.000Z', description: 'Compra', amount: -10, type: 'DEBIT', conta: 'Conta A', accountId: 'A', contaTipo: 'BANK', ...o });

test('centavos: conversão exata, sem ruído de ponto flutuante e sem zero presumido', () => {
  assert.equal(fin.paraCentavos(0.1 + 0.2), 30);
  assert.equal(fin.paraCentavos('12.5'), 1250);
  assert.equal(fin.paraCentavos(1.005), 101, 'meio centavo arredonda para cima');
  assert.equal(fin.paraCentavos(-3.456), -346);
  assert.equal(fin.paraCentavos(0), 0);
  for (const ruim of [null, undefined, '', 'abc', NaN, Infinity, {}, [], '1,5', 1e300]) assert.equal(fin.paraCentavos(ruim), null, String(ruim));
  assert.equal(fin.formatarCentavos(123456), 'R$ 1.234,56');
  assert.equal(fin.formatarCentavos(-5), '−R$ 0,05');
  assert.equal(fin.formatarCentavos(null), 'não disponível');
});

test('livro: soma de muitos valores quebrados fecha no centavo', () => {
  const trs = Array.from({ length: 1000 }, (_, i) => tx({ id: 'x' + i, amount: -0.1 }));
  const r = fin.resumir(fin.consolidar({ trs }).lancamentos);
  assert.equal(r.despesas.centavos, -10000, '1000 × R$ 0,10 = R$ 100,00 exatos');
  assert.equal(r.despesas.ids.length, 1000);
});

test('livro: Pix entre as próprias contas e aplicação não entram em receitas nem despesas', () => {
  const trs = [
    tx({ id: 's', amount: -500, description: 'Pix enviado|JOAO', operationType: 'PIX', accountId: 'A', conta: 'Conta A' }),
    tx({ id: 'e', amount: 500, type: 'CREDIT', description: 'Pix recebido|JOAO', operationType: 'PIX', accountId: 'B', conta: 'Conta B', date: '2026-12-10T13:00:00.000Z' }),
    tx({ id: 'a', amount: -200, description: 'Aplicação RDB' }),
    tx({ id: 'm', amount: -42.5, description: 'Mercado' }),
    tx({ id: 'r', amount: 3000, type: 'CREDIT', description: 'Salário' }),
  ];
  const { lancamentos } = fin.consolidar({ trs });
  const r = fin.resumir(lancamentos);
  assert.equal(r.receitas.centavos, 300000);
  assert.equal(r.despesas.centavos, -4250);
  assert.deepEqual(r.fora['entre-contas'].ids.sort(), ['b:e', 'b:s']);
  assert.equal(r.fora['entre-contas'].centavos, 0, 'o par se anula');
  assert.deepEqual(r.fora.aplicacao.ids, ['b:a']);
  assert.equal(r.saldo.centavos, 300000 - 4250);
});

test('livro: compra no cartão conta uma vez; o pagamento da fatura fica de fora', () => {
  const trs = [
    tx({ id: 'c1', contaTipo: 'CREDIT', conta: 'Cartão', accountId: 'K', amount: 120, description: 'Loja X' }),
    tx({ id: 'c2', contaTipo: 'CREDIT', conta: 'Cartão', accountId: 'K', amount: 80, description: 'Loja Y' }),
    tx({ id: 'pg', amount: -200, description: 'Pagamento de fatura Cartão' }),
  ];
  const { lancamentos, avisos } = fin.consolidar({ trs });
  const r = fin.resumir(lancamentos);
  assert.equal(r.despesas.centavos, -20000, 'R$ 200 de gasto, não R$ 400');
  assert.deepEqual(r.fora.fatura.ids, ['b:pg']);
  assert.equal(avisos.some((a) => a.tipo === 'fatura-sem-compras'), false);
});

test('livro: sem as compras do cartão, o pagamento da fatura volta a contar e avisa', () => {
  const trs = [tx({ id: 'pg', amount: -350, description: 'Pagamento de fatura Cartão' })];
  const { lancamentos, avisos } = fin.consolidar({ trs });
  assert.equal(fin.resumir(lancamentos).despesas.centavos, -35000, 'o gasto não some só porque falta o detalhe');
  assert.deepEqual(avisos.find((a) => a.tipo === 'fatura-sem-compras').ids, ['b:pg']);
});

test('livro: estorno reduz a despesa e a compra continua rastreável', () => {
  const trs = [
    tx({ id: 'compra', contaTipo: 'CREDIT', conta: 'Cartão', amount: 100, description: 'Loja Z' }),
    tx({ id: 'volta', contaTipo: 'CREDIT', conta: 'Cartão', amount: -100, type: 'CREDIT', description: 'Estorno Loja Z' }),
    tx({ id: 'parcial', contaTipo: 'CREDIT', conta: 'Cartão', amount: 60, description: 'Loja W' }),
    tx({ id: 'volta2', contaTipo: 'CREDIT', conta: 'Cartão', amount: -25.5, description: 'Estorno parcial Loja W' }),
  ];
  const r = fin.resumir(fin.consolidar({ trs }).lancamentos);
  assert.equal(r.estornos.centavos, 12550);
  assert.equal(r.despesas.centavos, -(10000 + 6000) + 12550);
  assert.deepEqual(r.despesas.ids.sort(), ['b:compra', 'b:parcial', 'b:volta', 'b:volta2']);
});

test('livro: valor ausente deixa o total parcial e nunca vira zero', () => {
  const trs = [tx({ id: 'ok', amount: -10 }), tx({ id: 'sem', amount: null }), tx({ id: 'txt', amount: 'abc' })];
  const gastos = [{ id: 1, dia: '2026-12-01', valor: null, desc: 'Sem preço' }, { id: 2, dia: '2026-12-02', valor: '7.5', desc: 'Pão' }];
  const { lancamentos } = fin.consolidar({ trs, gastos });
  const r = fin.resumir(lancamentos);
  assert.equal(r.parcial, true);
  assert.deepEqual(r.semValor.sort(), ['b:sem', 'b:txt', 'g:1']);
  assert.equal(r.despesas.centavos, -1000 - 750);
  assert.equal(r.procedencia, 'desconhecido');
  const sem = lancamentos.find((x) => x.id === 'b:sem');
  assert.equal(sem.centavos, null);
  assert.equal(sem.procedencia, 'desconhecido');
  assert.equal(fin.resumir([]).parcial, false);
  assert.equal(fin.resumir([]).despesas.centavos, 0);
});

test('livro: gasto do banco, nota e vínculo não contam duas vezes', () => {
  const trs = [tx({ id: 'PLG1', amount: -89.9, description: 'Farmácia' })];
  const gastos = [
    { id: 10, dia: '2026-12-10', valor: 89.9, desc: 'Farmácia', cat: 'saúde', banco: true, pluggyId: 'PLG1' },
    { id: 11, dia: '2026-12-10', valor: 50, desc: 'Nota mercado', nota: true, documento: 'NF-123' },
    { id: 12, dia: '2026-12-10', valor: 50, desc: 'Mercado (banco)', banco: true, documento: 'NF-123' },
    { id: 13, dia: '2026-12-11', valor: 20, desc: 'Padaria', vinculo: 'v1' },
    { id: 14, dia: '2026-12-11', valor: 20, desc: 'Padaria nota', nota: true, vinculo: 'v1' },
  ];
  const { lancamentos } = fin.consolidar({ trs, gastos });
  const r = fin.resumir(lancamentos);
  assert.equal(r.despesas.centavos, -(8990 + 5000 + 2000), 'cada compra uma vez');
  const banco = lancamentos.find((x) => x.id === 'b:PLG1');
  assert.deepEqual(banco.ligados, ['g:10']);
  assert.equal(banco.categoria, 'saúde', 'a categoria anotada enriquece o extrato');
  assert.equal(lancamentos.find((x) => x.id === 'g:10').fora, 'duplicada');
  assert.equal(lancamentos.find((x) => x.id === 'g:12').fora, 'duplicada');
  assert.equal(lancamentos.find((x) => x.id === 'g:14').duplicaDe, 'g:13');
  assert.deepEqual(r.fora.duplicada.ids.sort(), ['g:10', 'g:12', 'g:14']);
});

test('livro: valores parecidos de fontes diferentes só avisam, não somem', () => {
  const trs = [tx({ id: 'b1', amount: -30, date: '2026-12-05T12:00:00.000Z', description: 'Lanche' })];
  const gastos = [{ id: 1, dia: '2026-12-05', valor: 30, desc: 'Lanche à mão' }];
  const { lancamentos, avisos } = fin.consolidar({ trs, gastos });
  assert.equal(fin.resumir(lancamentos).despesas.centavos, -6000, 'sem ligação explícita, os dois contam');
  assert.equal(avisos[0].tipo, 'possivel-duplicata');
  assert.deepEqual(lancamentos.find((x) => x.id === 'g:1').possivelDuplicata, ['b:b1']);
});

test('livro: filtros, ordenação e páginas', () => {
  const trs = [];
  for (let i = 1; i <= 120; i++) trs.push(tx({ id: 'n' + i, amount: -i, date: `2026-11-${String((i % 28) + 1).padStart(2, '0')}T12:00:00.000Z`, description: i % 2 ? 'Mercado Bom' : 'Posto Shell', conta: i % 3 ? 'Conta A' : 'Conta B' }));
  const { lancamentos } = fin.consolidar({ trs });
  const so = fin.filtrar(lancamentos, { q: 'mercado' });
  assert.equal(so.length, 60);
  assert.equal(fin.filtrar(lancamentos, { q: 'MERCADO', conta: 'conta b' }).length, 20);
  assert.equal(fin.filtrar(lancamentos, { de: '2026-11-10', ate: '2026-11-12' }).every((x) => x.data >= '2026-11-10' && x.data <= '2026-11-12'), true);
  assert.equal(fin.filtrar(lancamentos, { de: 'lixo' }).length, 120, 'data inválida é ignorada');
  const p1 = fin.paginar(lancamentos, { ordem: 'valor-desc', pagina: 1, por: 50 });
  assert.equal(p1.itens.length, 50);
  assert.equal(p1.paginas, 3);
  assert.equal(p1.itens[0].centavos, -12000);
  const p3 = fin.paginar(lancamentos, { ordem: 'valor-desc', pagina: 99, por: 50 });
  assert.equal(p3.pagina, 3);
  assert.equal(p3.itens.length, 20);
  assert.equal(fin.paginar(lancamentos, { ordem: 'qualquer-coisa', por: 5000 }).porPagina, 200);
  assert.equal(fin.paginar(lancamentos, { ordem: 'qualquer-coisa' }).ordem, 'data-desc');
});

test('livro: parcelas futuras são estimativas e não repetem o que já foi lançado', () => {
  const mk = (n) => tx({ id: 'pc' + n, contaTipo: 'CREDIT', conta: 'Cartão', amount: 100, description: 'Notebook ' + n + '/4', date: `2026-${String(9 + n).padStart(2, '0')}-15T12:00:00.000Z`, creditCardMetadata: { installmentNumber: n, totalInstallments: 4 } });
  const { lancamentos } = fin.consolidar({ trs: [mk(1), mk(2), mk(3)] });
  const fut = fin.parcelasFuturas(lancamentos, { hoje: '2026-12-14' });
  assert.equal(fut.length, 1, 'só a parcela 4/4 falta');
  assert.equal(fut[0].parcela.n, 4);
  assert.equal(fut[0].data, '2027-01-15');
  assert.equal(fut[0].centavos, -10000);
  assert.equal(fut[0].procedencia, 'estimado');
  assert.equal(fut[0].origem, 'b:pc3');
  assert.equal(fin.parcelasFuturas([{ ...lancamentos[0], parcela: { n: 1, de: 12 }, data: '2026-12-31', fora: null }], { hoje: '2026-12-14' })[1].data, '2027-02-28', 'fim de mês não estoura');
});

test('livro: contas a pagar são conciliadas com o extrato sem reaproveitar lançamento', () => {
  const trs = [tx({ id: 'luz', amount: -150.25, date: '2026-12-09T12:00:00.000Z', description: 'Celesc' }), tx({ id: 'luz2', amount: -150.25, date: '2026-12-20T12:00:00.000Z', description: 'Celesc' })];
  const { lancamentos } = fin.consolidar({ trs });
  const contas = [
    { id: 'c1', tipo: 'despesa', nome: 'Luz', valor: 150.25, data: '2026-12-10', pago: true },
    { id: 'c2', tipo: 'despesa', nome: 'Luz (outra)', valor: 150.25, data: '2026-12-10', pago: true },
    { id: 'c3', tipo: 'despesa', nome: 'Água', valor: 80, data: '2026-12-15', pago: false },
    { id: 'c4', tipo: 'receita', nome: 'Aluguel recebido', valor: 900, data: '2026-12-05', pago: true },
    { id: 'c5', tipo: 'despesa', nome: 'Sem valor', valor: null, data: '2026-12-05', pago: false },
  ];
  const r = fin.conciliarContas(contas, lancamentos);
  assert.deepEqual(r.map((x) => x.situacao), ['conciliada', 'paga-sem-extrato', 'aberta', 'paga-sem-extrato', 'sem-valor']);
  assert.equal(r[0].extratoId, 'b:luz');
  assert.equal(r[4].centavos, null);
  assert.equal(r[4].procedencia, 'desconhecido');
});

// ---------- M01: painel web ----------
async function painelDeTeste(extra = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-p1-'));
  const { criarPainel, hashSenha } = require('./painel');
  fs.writeFileSync(path.join(base, 'painel-senha.json'), JSON.stringify(hashSenha('senha-de-teste-123')));
  fs.cpSync(path.join(__dirname, 'painel-web'), path.join(base, 'painel-web'), { recursive: true });
  const painel = criarPainel({ base, estado: {}, salvarEstado() {}, log() {}, opcoes: null, extras: null, mercado: null, financas: null, tiposAvisos: {}, host: '127.0.0.1', porta: 0, ...extra });
  const srv = painel.iniciar();
  if (!srv.listening) await once(srv, 'listening');
  const url = 'http://127.0.0.1:' + srv.address().port;
  const entrar = async () => {
    const r = await fetch(url + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ senha: 'senha-de-teste-123' }) });
    const cookie = String(r.headers.get('set-cookie')).split(';')[0];
    const s = await fetch(url + '/api/sessao', { headers: { cookie } }).then((x) => x.json());
    return { cookie, csrf: s.csrf };
  };
  return { url, srv, base, entrar, fechar: () => { srv.close(); fs.rmSync(base, { recursive: true, force: true }); } };
}

test('painel: o tema é aplicado por arquivo próprio, porque a política de segurança bloqueia script no HTML', async () => {
  const html = fs.readFileSync(path.join(__dirname, 'painel-web', 'index.html'), 'utf8');
  assert.doesNotMatch(html.replace(/<script[^>]*\bsrc=[^>]*><\/script>/g, ''), /<script/i, 'nenhum script embutido no HTML');
  assert.match(html, /<script src="\/tema\.js"><\/script>/, 'carrega o tema antes da folha de estilo, sem defer');
  assert.ok(html.indexOf('/tema.js') < html.indexOf('/app.css'));
  const p = await painelDeTeste();
  try {
    const r = await fetch(p.url + '/tema.js');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /javascript/);
    assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
    assert.doesNotMatch(r.headers.get('content-security-policy'), /unsafe-inline.*script-src|script-src[^;]*unsafe-inline/);
    assert.match(await r.text(), /localStorage\.getItem\('tema'\)/);
    assert.equal((await fetch(p.url + '/painel.js')).status, 404, 'só os arquivos do painel são servidos');
    assert.equal((await fetch(p.url + '/../painel.js')).status, 404);
  } finally { p.fechar(); }
});

test('painel: o resumo de Hoje não mostra ✓ quando os dados estão indisponíveis', () => {
  const app = fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');
  assert.match(app, /n \? '☼' : d\.dia \? '✓' : '!'/);
});

test('painel: /api/financeiro exige sessão e devolve centavos, fontes, filtros e o caminho até os lançamentos', async () => {
  const trs = [
    tx({ id: 'sal', amount: 3000, type: 'CREDIT', description: 'Salário', date: '2026-12-01T12:00:00.000Z' }),
    tx({ id: 'mer', amount: -150.5, description: 'Mercado Bom', date: '2026-12-03T12:00:00.000Z' }),
    tx({ id: 'app', amount: -400, description: 'Aplicação RDB', date: '2026-12-04T12:00:00.000Z' }),
    tx({ id: 'cc', contaTipo: 'CREDIT', conta: 'Cartão', accountId: 'K', amount: 99.99, description: 'Loja Cartão', date: '2026-12-05T12:00:00.000Z' }),
    tx({ id: 'sem', amount: null, description: 'Sem valor', date: '2026-12-06T12:00:00.000Z' }),
  ];
  const estado = { extras: { gastos: [{ id: 1, dia: '2026-12-07', valor: '12.34', desc: 'Pão', cat: 'mercado' }] }, contas: { lanc: [{ id: 'c1', tipo: 'despesa', nome: 'Luz', valor: 150.5, data: '2026-12-03', pago: true }] } };
  const p = await painelDeTeste({ estado, intervaloBanco: 5, financas: { pluggyOk: () => true, transacoes: async () => trs, saldos: async () => null, nomes: () => ({}) } });
  try {
    assert.equal((await fetch(p.url + '/api/financeiro')).status, 401, 'sem sessão não mostra dinheiro');
    const { cookie } = await p.entrar();
    const pedir = (q = '') => fetch(p.url + '/api/financeiro' + q, { headers: { cookie } }).then((r) => r.json());
    let j = await pedir();
    for (let i = 0; i < 40 && !j.fontes.extrato.lancamentos; i++) { await new Promise((r) => setTimeout(r, 25)); j = await pedir(); }
    assert.equal(j.unidade, 'centavos');
    assert.equal(j.fontes.extrato.estado, 'real');
    assert.equal(j.fontes.extrato.conectado, true);
    assert.equal(j.resumo.receitas.centavos, 300000);
    assert.equal(j.resumo.despesas.centavos, -(15050 + 9999 + 1234));
    assert.equal(j.resumo.fora.aplicacao.centavos, -40000);
    assert.equal(j.resumo.parcial, true, 'um lançamento sem valor deixa o total parcial');
    assert.equal(j.resumo.semValor, 1);
    assert.equal(j.resumo.procedencia, 'desconhecido');
    assert.equal(j.conciliacao.conciliada, 1);
    assert.equal(j.total, 6);
    assert.equal(typeof j.itens[0].centavos === 'number' || j.itens[0].centavos === null, true);
    // do indicador ao registro: a lista passa a mostrar só o que compõe o valor
    const dep = await pedir('?indicador=despesas&ordem=valor-desc');
    assert.deepEqual(dep.itens.map((x) => x.id), ['b:mer', 'b:cc', 'g:1']);
    assert.equal(dep.itens.reduce((a, x) => a + x.centavos, 0), j.resumo.despesas.centavos, 'a lista fecha com o indicador');
    assert.deepEqual((await pedir('?indicador=fora:aplicacao')).itens.map((x) => x.id), ['b:app']);
    assert.deepEqual((await pedir('?indicador=sem-valor')).itens.map((x) => x.id), ['b:sem']);
    assert.equal((await pedir('?indicador=qualquer')).total, 6, 'indicador desconhecido não filtra nem quebra');
    const filtro = await pedir('?q=bom&por=1&pagina=1');
    assert.equal(filtro.total, 1);
    assert.equal(filtro.itens.length, 1);
    assert.equal((await pedir('?de=2026-12-05&ate=2026-12-06')).total, 2);
    assert.doesNotMatch(JSON.stringify(j), /senha|token|cpf/i);
  } finally { p.fechar(); }
});

test('painel: /api/financeiro com o banco desconectado não inventa zero', async () => {
  const p = await painelDeTeste({ estado: {} });
  try {
    const { cookie } = await p.entrar();
    const j = await fetch(p.url + '/api/financeiro', { headers: { cookie } }).then((r) => r.json());
    assert.equal(j.fontes.extrato.conectado, false);
    assert.equal(j.fontes.extrato.estado, 'desconhecido');
    assert.equal(j.fontes.gastos.estado, 'desconhecido');
    assert.equal(j.total, 0);
    assert.equal(j.resumo.parcial, false);
    assert.equal(j.resumo.receitas.quantidade, 0);
  } finally { p.fechar(); }
});

// ---------- M02: matriz Fonte → Campo → Endpoint → Tela ----------
test('painel: matriz de dados cobre tudo o que /api/dados devolve e só cita endpoints e telas que existem', async () => {
  const { MATRIZ, markdown } = require('./painel-matriz');
  const { criarPainel } = require('./painel');
  const painel = criarPainel({ base: os.tmpdir(), estado: {}, salvarEstado() {}, log() {}, opcoes: null, extras: null, mercado: null, financas: null, tiposAvisos: {}, host: '127.0.0.1', porta: 0 });
  const d = await painel.dados();
  const citados = new Set(MATRIZ.filter((m) => m.endpoint === '/api/dados' || m.endpoint.startsWith('/api/dados?')).map((m) => m.campo.split('.')[0].split(' ')[0]));
  const faltam = Object.keys(d).filter((k) => !citados.has(k));
  assert.deepEqual(faltam, [], 'campos de /api/dados sem linha na matriz: ' + faltam.join(', '));
  const fonte = fs.readFileSync(path.join(__dirname, 'painel.js'), 'utf8');
  for (const e of new Set(MATRIZ.map((m) => m.endpoint).filter(Boolean))) {
    const rota = e.split('?')[0];
    assert.ok(fonte.includes("'" + rota + "'") || fonte.includes('\\/api\\/' + rota.replace('/api/', '').replace(/\/$/, '')), 'endpoint inexistente em painel.js: ' + e);
  }
  const telas = new Set(require('./painel-web-destinos'));
  for (const m of MATRIZ.filter((x) => x.tela)) assert.ok(telas.has(m.tela), 'tela inexistente: ' + m.tela + ' (' + m.campo + ')');
  assert.ok(MATRIZ.filter((m) => m.exposicao === 'nenhuma').every((m) => m.nota), 'o que fica de fora diz o motivo');
  assert.equal(fs.readFileSync(path.join(__dirname, 'PAINEL-MATRIZ.md'), 'utf8'), markdown(), 'PAINEL-MATRIZ.md está desatualizado: rode node painel-matriz.js --md');
});

// ---------- M06: central de tarefas ----------
test('tarefas: cada origem recebe categoria, prioridade, prazo, responsável, próxima ação e as ações que existem de verdade', () => {
  const { enriquecer } = require('./tarefas-central');
  const trabalho = require('./painel-trabalho');
  const agora = Date.parse('2026-12-14T15:00:00Z');
  const estado = {
    pedidosDiretos: { itens: [
      { id: 'W1', tipo: 'consulta', canal: 'Meu', situacao: 'fila', criadoEm: agora - 1000, em: agora - 1000, cancelavel: true },
      { id: 'W2', tipo: 'consulta', canal: 'Meu', situacao: 'encerrado', criadoEm: agora - 90000, em: agora - 90000 },
    ] },
    historicoAutorizacoes: [{ situacao: 'pendente', ate: agora + 3 * 3600000, pedido: 'W1' }],
    pesquisas: { itens: { 1: { n: 1, tema: 'Cafeteira', situacao: 'rodando', origem: 'grupo', em: agora - 5000 } } },
    compromissos: { itens: [{ id: 7, tipo: 'lembrete', texto: 'Ligar para o dentista', quando: new Date(agora + 86400000).toISOString() }] },
  };
  const dia = { contas: { aPagar: [{ n: 3, nome: 'Internet', data: '2026-12-10' }, { n: 4, nome: 'Água', data: '2026-12-14' }] } };
  const bruto = trabalho.tarefasDoEstado(estado, [], { dia, agora });
  const lista = enriquecer([...bruto, bruto[0]], { agora });
  assert.equal(new Set(lista.map((t) => t.chave)).size, lista.length, 'sem repetição por origem+id');
  const por = (id) => lista.find((t) => t.id === id);
  const w1 = por('W1');
  assert.equal(w1.categoria, 'Pedidos do WhatsApp');
  assert.equal(w1.prioridade, 'alta', 'autorização que vence em menos de 24 h');
  assert.equal(w1.responsavel, 'dono');
  assert.equal(w1.prazo, agora + 3 * 3600000);
  assert.equal(w1.registro, 'hoje/tarefas/W1');
  assert.deepEqual(w1.acoes.cancelar, { onde: 'aqui', rota: '/api/tarefas/cancelar' });
  assert.equal(w1.acoes.concluir, null, 'não finge poder concluir um pedido do WhatsApp');
  assert.equal(por('W2').prioridade, 'baixa');
  assert.equal(por('W2').responsavel, 'ninguem');
  assert.equal(por('W2').acoes.cancelar, null);
  assert.equal(por('P1').categoria, 'Pesquisas');
  assert.equal(por('P1').responsavel, 'robo');
  const lembrete = por('A7');
  assert.equal(lembrete.categoria, 'Agenda');
  assert.deepEqual([lembrete.acoes.concluir.acao, lembrete.acoes.adiar.acao, lembrete.acoes.cancelar.acao], ['agendaFeito', 'agendaMudar', 'agendaCancelar']);
  assert.equal(por('C3').prioridade, 'alta', 'conta vencida');
  assert.ok(por('C3').prazo < agora);
  assert.equal(por('C4').prioridade, 'normal');
  assert.equal(por('C3').acoes.concluir.acao, 'pagar');
  assert.ok(lista.every((t) => t.proximaAcao && t.categoria && ['alta', 'normal', 'baixa'].includes(t.prioridade)));
  const ordem = lista.map((t) => t.prioridade);
  assert.deepEqual(ordem, [...ordem].sort((a, b) => ({ alta: 0, normal: 1, baixa: 2 }[a] - { alta: 0, normal: 1, baixa: 2 }[b])), 'prioridade alta primeiro');
  assert.deepEqual(enriquecer(null), []);
  assert.deepEqual(enriquecer([null, 5, undefined]), []);
});
